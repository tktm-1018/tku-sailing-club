# 帆の模様（平塗りの PNG）を作る。帆を平らに広げた座標（m）で描く。
# 実行: python3 tools/boat3d/sail_tex.py [出力フォルダ]   （既定は models/）
# 出力: dinghy470-main-s.png（メインの右舷の面）, dinghy470-main-p.png（左舷の面）, dinghy470-jib.png  … 写真のような色（確認用ページ・実写の見え方）
#       dinghy470-main-s-print.png, dinghy470-main-p-print.png, dinghy470-jib-print.png              … 版画の色（トップページの版画の見え方）
# 番号と級章は両面に貼る（右舷が上、規則どおり）。写真のような色では、反対の面のものが布ごしに薄く裏返しで見える。
# 版画の色は、和紙の白・墨・藍だけで描き、帆の縁を墨で縁取る（反対の面の文字は描かない）。
import os
import sys
import math
import numpy as np
from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import lines as L   # noqa: E402

OUT = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, '..', '..', 'models')
SS = 3   # 縁をなめらかにするため、いったん大きく描いてから縮める


def mix(a, b, t):
    return tuple(int(round(x + (y - x) * t)) for x, y in zip(a, b))


# 版画の色（サイトの配色と同じ: 白 #fbf8ef, 墨 #15171b, 藍 #1d3f75, 薄藍 #a9bfd8）
WHITE, SUMI, AI, AI_PALE = (251, 248, 239), (21, 23, 27), (29, 63, 117), (169, 191, 216)
# NUM = 帆番号と国の文字, CLASS = 級章, GHOST = 反対の面の文字の濃さ, RIM = 窓の縁の幅の倍率, EDGE = 帆の縁取りの色（None = 縁取らない）
PALETTES = {
    'live': dict(SAIL=(245, 245, 241), SEAM=(224, 226, 223), TAPE=(251, 251, 249), TAPE_EDGE=(229, 231, 228), PATCH=(235, 237, 234),
                 BATTEN=(212, 216, 214), WINDOW=(171, 191, 207), WINDOW_EDGE=(238, 240, 237), NUM=(200, 38, 30), CLASS=(30, 80, 170),
                 PLATE=(64, 68, 74), EYE=(150, 156, 160), GHOST=0.20, RIM=1.0, EDGE=None),
    'print': dict(SAIL=WHITE, SEAM=mix(WHITE, SUMI, 0.22), TAPE=WHITE, TAPE_EDGE=WHITE, PATCH=WHITE,
                  BATTEN=mix(WHITE, AI, 0.55), WINDOW=AI_PALE, WINDOW_EDGE=SUMI, NUM=SUMI, CLASS=AI,
                  PLATE=SUMI, EYE=SUMI, GHOST=0.0, RIM=0.45, EDGE=SUMI),
}
EDGE_W = 0.08   # 縁取りの線の幅（m）。線は帆の縁の上に引くので、帆の内側に見えるのは半分の 4cm


def use(style):
    """これから描く絵の色を選ぶ（'live' / 'print'）"""
    globals().update(PALETTES[style])


use('live')
BOLD = '/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf'
ITALIC = '/usr/share/fonts/truetype/liberation/LiberationSans-BoldItalic.ttf'


class Sheet:
    """帆の座標（m）で描ける紙"""

    def __init__(self, box, pw, ph):
        self.x0, self.y0, self.w, self.h = box
        self.pw, self.ph = pw * SS, ph * SS
        self.s = self.pw / self.w            # 1m あたりの画素数
        self.im = Image.new('RGB', (self.pw, self.ph), SAIL)
        self.d = ImageDraw.Draw(self.im)

    def px(self, p):
        return ((p[0] - self.x0) * self.s, (self.y0 + self.h - p[1]) * self.s)

    def poly(self, pts, fill):
        self.d.polygon([self.px(p) for p in pts], fill=fill)

    def line(self, pts, fill, width):
        self.d.line([self.px(p) for p in pts], fill=fill, width=max(1, int(round(width * self.s))), joint='curve')

    def dot(self, c, r, fill):
        x, y = self.px(c); r *= self.s
        self.d.ellipse([x - r, y - r, x + r, y + r], fill=fill)

    def text(self, s, font_path, cap_h, centre, fill, mirror=False, strength=1.0, spacing=0.0):
        """大文字の高さが cap_h (m) になる大きさで、centre を中心に文字を書く。mirror: 左右を裏返す"""
        size = 400
        f = ImageFont.truetype(font_path, size)
        cap = f.getbbox('H')[3] - f.getbbox('H')[1]
        f = ImageFont.truetype(font_path, int(round(size * cap_h * self.s / cap)))
        adv = [f.getlength(ch) for ch in s]
        gap = spacing * self.s
        tw = int(sum(adv) + gap * (len(s) - 1)) + 8
        b = f.getbbox('H')
        th = b[3] - b[1]
        layer = Image.new('L', (tw + 40, th + 40), 0)
        ld = ImageDraw.Draw(layer)
        x = 20
        for ch, a in zip(s, adv):
            ld.text((x, 20 - b[1]), ch, font=f, fill=255)
            x += a + gap
        if mirror:
            layer = layer.transpose(Image.Transpose.FLIP_LEFT_RIGHT)
        if strength < 1:
            layer = layer.point(lambda v: int(v * strength))
        cx, cy = self.px(centre)
        self.im.paste(Image.new('RGB', layer.size, fill), (int(cx - layer.size[0] / 2), int(cy - layer.size[1] / 2)), layer)

    def save(self, path, colors=128):
        im = self.im.resize((self.pw // SS, self.ph // SS), Image.Resampling.LANCZOS)
        im = im.quantize(colors=colors, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE)
        im.save(path, optimize=True)
        return im


def unit(v):
    v = np.asarray(v, float)
    return v / np.linalg.norm(v)


def fan(sheet, corner, a, b, r, n_ray=5):
    """角の当て布（扇形）。corner から a, b の向きへ半径 r"""
    a, b = unit(a), unit(b)
    a0, a1 = math.atan2(a[1], a[0]), math.atan2(b[1], b[0])
    d = (a1 - a0 + math.pi) % (2 * math.pi) - math.pi
    arc = [(corner[0] + r * math.cos(a0 + d * k / 24), corner[1] + r * math.sin(a0 + d * k / 24)) for k in range(25)]
    sheet.poly([corner] + arc, PATCH)
    sheet.line(arc, SEAM, 0.007)
    for k in range(1, n_ray):
        t = a0 + d * k / n_ray
        sheet.line([corner, (corner[0] + r * math.cos(t), corner[1] + r * math.sin(t))], SEAM, 0.005)


def window(sheet, quad, r=0.035):
    sheet.poly(quad, WINDOW_EDGE)
    c = np.mean(np.asarray(quad, float), axis=0)
    inner = [tuple(np.asarray(p) + unit(c - np.asarray(p)) * r * RIM) for p in quad]
    sheet.poly(inner, WINDOW)
    # 窓に映る空（斜めの薄い帯）
    a, b, cc, dd = [np.asarray(p, float) for p in inner]
    for t0, t1 in ((0.16, 0.30), (0.40, 0.46)):
        sheet.poly([tuple(a + (b - a) * t0), tuple(a + (b - a) * t1), tuple(dd + (cc - dd) * (t1 - 0.08)), tuple(dd + (cc - dd) * (t0 - 0.08))],
                   mix(WINDOW, (255, 255, 255), 0.22))


# ---------------------------------------------------------------------
# メインセール
# ---------------------------------------------------------------------
def main_sheet(side, style='live'):
    """side: 's' = 右舷から見る面, 'p' = 左舷から見る面"""
    use(style)
    sh = Sheet(L.MAIN_TEX, 1024, 2048)
    leech = np.array([L.main_flat(1.0, v) for v in np.linspace(0, 1, 400)])
    foot = np.array([L.main_flat(u, 0.0) for u in np.linspace(0, 1, 40)])
    clew, head = leech[0], leech[-1]
    t = unit(head - clew)                    # リーチの向き（クリュー→頭）
    n = np.array([-t[1], t[0]])              # リーチに直角でラフの側へ
    if n[0] > 0:
        n = -n
    s_leech = (leech - head) @ (-t)          # 頭からリーチに沿った距離

    def leech_at(s):
        return np.array([np.interp(s, s_leech[::-1], leech[::-1, k]) for k in (0, 1)])

    # 縫い目（リーチに直角の横はぎ）
    for s in np.arange(0.55, 6.2, 0.62):
        p = leech_at(s)
        sh.line([tuple(p + t * 0.0), tuple(p + n * 3.2)], SEAM, 0.007)
    # 角の当て布
    fan(sh, (0.0, 0.0), foot[-1] - foot[0], (0, 1), 0.52)
    fan(sh, tuple(clew), foot[-2] - foot[-1], leech[6] - leech[0], 0.60)
    fan(sh, (0.07, L.LUFF), (0, -1), leech[-8] - leech[-1], 0.62)
    # 窓（タックの近く、ブームのすぐ上）
    window(sh, [(0.42, 0.30), (1.50, 0.335), (1.42, 0.665), (0.42, 0.60)])
    # バテン（リーチから直角に入る 3 本）
    for s, ln in ((2.00, 0.50), (3.35, 0.50), (4.75, 0.70)):
        p = leech_at(s)
        sh.line([tuple(p - n * 0.01), tuple(p + n * ln)], BATTEN, 0.046)
        sh.line([tuple(p + n * 0.0), tuple(p + n * 0.05)], mix(BATTEN, (0, 0, 0), 0.25), 0.046)
    # 縁のテープ
    sh.poly([(-0.05, -0.12), (0.052, -0.12), (0.052, L.LUFF + 0.12), (-0.05, L.LUFF + 0.12)], TAPE)
    sh.line([(0.052, -0.12), (0.052, L.LUFF + 0.12)], TAPE_EDGE, 0.006)
    sh.line([tuple(p) for p in leech], TAPE, 0.06)
    sh.line([tuple(p - np.array([0.032, 0.0])) for p in leech], TAPE_EDGE, 0.005)
    sh.line([tuple(p) for p in foot], TAPE, 0.07)
    sh.line([tuple(p + np.array([0.0, 0.037])) for p in foot], TAPE_EDGE, 0.005)
    # 版画: 帆の縁（ラフ・リーチ・フット・頭）を墨で縁取る
    if EDGE:
        for edge in ([L.main_flat(0.0, v) for v in np.linspace(0, 1, 60)], [tuple(p) for p in leech], [tuple(p) for p in foot],
                     [L.main_flat(u, 1.0) for u in np.linspace(0, 1, 6)]):
            sh.line(edge, EDGE, EDGE_W)
    # ヘッドボードと鳩目
    sh.poly([(0.0, L.LUFF + 0.02), (0.15, L.LUFF + 0.02), (0.15, L.LUFF - 0.05), (0.03, L.LUFF - 0.17), (0.0, L.LUFF - 0.17)], PLATE)
    for c in ((0.045, 0.045), (clew[0] - 0.06, clew[1] + 0.045), (0.045, 0.19)):
        sh.dot(c, 0.022, EYE); sh.dot(c, 0.010, SAIL)

    # 級章・番号。右舷の面のものが上（規則）。反対の面のものは裏返しで薄く見える
    def centre_x(y, k=0.45):
        v = y / L.LUFF
        return k * L.main_width(v) + 0.06

    marks = [   # (文字, 書体, 大文字の高さ, 右舷の高さ, 左舷の高さ, 色, 字間)
        ('141', BOLD, 0.150, 5.210, 5.010, NUM, 0.012),
        ('470', ITALIC, 0.300, 4.560, 4.150, CLASS, 0.010),
        ('JPN', BOLD, 0.300, 3.500, 2.570, NUM, 0.035),
        ('4463', BOLD, 0.300, 3.110, 2.180, NUM, 0.035),
    ]
    for s, font, cap, ys, yp, col, sp in marks:
        for which, y in (('s', ys), ('p', yp)):
            own = which == side
            if not own and GHOST <= 0:
                continue
            # 絵の横方向はラフ→リーチ。左舷から見るとそのまま、右舷から見ると裏返しになるので、右舷の文字は裏返して描く
            sh.text(s, font, cap, (centre_x(y), y), col, mirror=(which == 's'), strength=1.0 if own else GHOST, spacing=sp)
    return sh


# ---------------------------------------------------------------------
# ジブ
# ---------------------------------------------------------------------
def jib_sheet(style='live'):
    use(style)
    sh = Sheet(L.JIB_TEX, 512, 1024)
    leech = np.array([L.jib_flat(1.0, v) for v in np.linspace(0, 1, 200)])
    foot = np.array([L.jib_flat(u, 0.0) for u in np.linspace(0, 1, 40)])
    clew, head = leech[0], leech[-1]
    t = unit(head - clew)
    n = np.array([-t[1], t[0]])
    if n[0] > 0:
        n = -n
    for s in np.arange(0.45, 3.6, 0.52):
        p = clew + t * s
        sh.line([tuple(p - n * 0.05), tuple(p + n * 2.2)], SEAM, 0.007)
    f = unit(foot[-1] - foot[0])
    fn = np.array([-f[1], f[0]])
    fan(sh, (0.0, 0.0), f, (0, 1), 0.40)
    fan(sh, tuple(clew), -f, t, 0.48)
    fan(sh, (0.0, L.JIB_LUFF), (0, -1), -t, 0.42)
    o = f * 0.50 + fn * 0.24
    window(sh, [tuple(o), tuple(o + f * 0.80), tuple(o + f * 0.80 + fn * 0.36), tuple(o + fn * 0.36)], r=0.03)
    sh.poly([(-0.05, -0.07), (0.036, -0.07), (0.036, L.JIB_LUFF + 0.07), (-0.05, L.JIB_LUFF + 0.07)], TAPE)
    sh.line([(0.036, -0.07), (0.036, L.JIB_LUFF + 0.07)], TAPE_EDGE, 0.006)
    sh.line([tuple(p) for p in leech], TAPE, 0.05)
    sh.line([tuple(p + n * 0.027) for p in leech], TAPE_EDGE, 0.005)
    sh.line([tuple(p) for p in foot], TAPE, 0.06)
    sh.line([tuple(p + fn * 0.032) for p in foot], TAPE_EDGE, 0.005)
    if EDGE:
        for edge in ([L.jib_flat(0.0, v) for v in np.linspace(0, 1, 40)], [tuple(p) for p in leech], [tuple(p) for p in foot],
                     [L.jib_flat(u, 1.0) for u in np.linspace(0, 1, 4)]):
            sh.line(edge, EDGE, EDGE_W)
    for c in ((0.04, 0.05), tuple(clew - f * 0.05 + fn * 0.035), (0.03, L.JIB_LUFF - 0.05)):
        sh.dot(c, 0.020, EYE); sh.dot(c, 0.009, SAIL)
    return sh


if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    # 版画の色は色数が少ないので、少ない色数で足りる（ファイルが小さくなる）
    for style, tail, n_main, n_jib in (('live', '', 128, 64), ('print', '-print', 48, 32)):
        for side in ('s', 'p'):
            p = os.path.join(OUT, 'dinghy470-main-%s%s.png' % (side, tail))
            main_sheet(side, style).save(p, colors=n_main)
            print(os.path.normpath(p), os.path.getsize(p))
        p = os.path.join(OUT, 'dinghy470-jib%s.png' % tail)
        jib_sheet(style).save(p, colors=n_jib)
        print(os.path.normpath(p), os.path.getsize(p))
